import { describe, expect, it } from "vitest";
import { readServerPreferences } from "../../src/services/preferences.js";
import { hasPermission } from "../../src/config/permissions.js";

describe("saved layout", () => {
  it("finds the settings of this user in the answer of the server", () => {
    const answer = { sbs: { dashboard: { 1: { columns: 4 }, 2: { columns: 2 } }, layout: { 1: { sidebar: "dark" } } } };
    expect(readServerPreferences(answer, 1)).toEqual([["sbs.dashboard.1", { columns: 4 }], ["sbs.layout.1", { sidebar: "dark" }]]);
    expect(readServerPreferences(answer, 3)).toEqual([]);
    expect(readServerPreferences(null, 1)).toEqual([]);
  });
});

describe("hasPermission", () => {
  it("accepts one of several permissions and refuses the rest", () => {
    expect(hasPermission(["sales.create"], ["sales.view", "sales.create"])).toBe(true);
    expect(hasPermission(["sales.view"], "settings.update")).toBe(false);
    expect(hasPermission([], "sales.view")).toBe(false);
    expect(hasPermission(["*"], "anything")).toBe(true);
  });
});
