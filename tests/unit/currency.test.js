import { describe, expect, it } from "vitest";
import { formatAmount, formatMoney, fromBase, roundTo, toBase } from "../../src/services/currency.js";

describe("roundTo", () => {
  it.each([
    [1.005, 2, 1.01],
    [2.675, 2, 2.68],
    [-1.005, 2, -1.01],
    [0.0004, 2, 0],
    [-0.0004, 2, 0],
    [1234.5, 0, 1235],
  ])("rounds %s to %s decimals", (value, decimals, expected) => {
    expect(roundTo(value, decimals)).toBe(expected);
  });
});

describe("USD and riel", () => {
  it("shows riel without decimals", () => {
    expect(fromBase(10.5, "KHR", 4047)).toBe(42494);
    expect(formatMoney(10, { currency: "KHR", rate: 4000 })).toBe("៛40,000");
    expect(formatAmount(-5, "USD")).toBe("-$5.00");
  });

  it("changes riel to USD with the asked number of decimals", () => {
    expect(toBase(1000, "KHR", 4047)).toBe(0.25);
    expect(toBase(1000, "KHR", 4047, 4)).toBe(0.2471);
  });
});
