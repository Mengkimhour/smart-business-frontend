import { describe, expect, it } from "vitest";
import { ApiError, errorKey, errorMessage, fieldErrors } from "../../src/services/apiCore.js";
import en from "../../src/i18n/en.js";

const t = (key) => key.split(".").reduce((o, k) => o?.[k], en) ?? key;

describe("error texts", () => {
  it("shows the reason of the server next to the field", () => {
    const error = new ApiError(422, "Validation failed", { sku: ["The sku has already been taken."] });
    expect(fieldErrors(error, t)).toEqual({ sku: "The sku has already been taken." });
    expect(errorMessage(error, t)).toBe("The sku has already been taken.");
  });

  it("finds errors of lines in a list", () => {
    const error = new ApiError(422, "x", { "items.0.qty": ["The quantity is too high."] });
    expect(fieldErrors(error, t).items).toBe("The quantity is too high.");
  });

  it("shows why something is refused", () => {
    expect(errorMessage(new ApiError(422, "This order was already refunded."), t)).toBe("This order was already refunded.");
    expect(errorMessage(new ApiError(403, "Your account is inactive."), t)).toBe("Your account is inactive.");
  });

  it("never shows technical details of a server fault", () => {
    expect(errorMessage(new ApiError(500, "SQLSTATE[42P01]: table does not exist"), t)).toBe(en.errors.server);
    expect(errorMessage(new ApiError(404, "No query results for model [App\\Models\\Sale] 5"), t)).toBe(en.errors.notFound);
    expect(errorMessage(new ApiError(0, "Network error"), t)).toBe(en.errors.network);
  });

  it("knows every status", () => {
    expect([0, 401, 403, 404, 409, 422, 429, 503, 418].map((status) => errorKey({ status }))).toEqual([
      "errors.network", "errors.unauthorized", "errors.forbidden", "errors.notFound", "errors.conflict", "errors.validation", "errors.rateLimited", "errors.server", "errors.generic",
    ]);
  });
});
