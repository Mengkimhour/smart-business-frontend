/**
 * Totals of a sale, calculated exactly like the server (SaleService::checkout):
 * whole numbers instead of floating point, and "half up" rounding at every step.
 * The server always calculates again; this only keeps the page and the receipt equal.
 */
import { roundTo } from "./currency.js";

/** Decimal number → whole number of 1/10^decimals units ("12.5", 2 → 1250n). */
function scaled(value, decimals) {
  const text = Number(value || 0).toFixed(decimals);
  return BigInt(text.replace(".", ""));
}

/** Divide and round half up (positive numbers). */
const divide = (n, by) => (n * 2n + by) / (by * 2n);

/** The price of one unit. A product without a wholesale price keeps its normal price. */
export function unitPrice(product, wholesale = false) {
  const special = Number(product.wholesale_price) || 0;
  return wholesale && special > 0 ? special : Number(product.selling_price) || 0;
}

/** @param {{product: object, qty: number}[]} cart */
export function saleTotals(cart, { wholesale = false, discountPercent = 0, taxRate = 0 } = {}) {
  let subtotal = 0n;
  const lines = cart.map(({ product, qty }) => {
    const price = unitPrice(product, wholesale);
    const total = divide(scaled(price, 2) * scaled(qty, 3), 1000n);
    subtotal += total;
    return { product, qty, price, total: Number(total) / 100 };
  });

  const percent = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const discount = divide(subtotal * scaled(percent, 2), 10000n);
  const taxable = subtotal - discount;
  const tax = divide(taxable * scaled(taxRate, 2), 10000n);
  const usd = (cents) => Number(cents) / 100;

  return { lines, subtotal: usd(subtotal), discount: usd(discount), tax: usd(tax), total: usd(taxable + tax) };
}

/**
 * Cash in riel is rounded, because small notes do not exist (CashRounding on the server).
 * Returns the difference: 90,118 riel with "nearest 100" gives -18. Everything else is 0.
 */
export function cashRounding(amount, currency, increment, method) {
  const step = Number(increment) || 0;
  const rest = step > 0 && currency === "KHR" ? Math.round(amount) % step : 0;
  if (!rest) return 0;
  const up = method === "up" || (method !== "down" && rest * 2 >= step);
  return up ? step - rest : -rest;
}

/** Quantity in one step: 3 decimals at most, never below zero. */
export const cleanQty = (value) => Math.max(0, Math.round((Number(value) || 0) * 1000) / 1000);

/**
 * The amount for the chosen lines, calculated like the server (RefundService): the
 * returned share of the discounted price and of the tax, minus earlier refunds. When
 * everything is returned, exactly the rest of the order total is paid back.
 */
export function refundPreview(options, chosen) {
  const returned = (i) => roundTo(i.refunded_qty + (chosen[i.sale_item_id]?.qty || 0), 3);
  const net = options.subtotal - options.discount;
  if (options.items.every((i) => returned(i) >= i.qty)) return roundTo(net + options.tax - options.refunded_total, 2);
  if (!options.subtotal) return 0;
  const share = options.items.reduce((sum, i) => sum + (i.line_total / i.qty) * returned(i), 0) / options.subtotal;
  return Math.max(0, roundTo(roundTo(net * share, 2) + roundTo(options.tax * share, 2) - options.refunded_total, 2));
}
