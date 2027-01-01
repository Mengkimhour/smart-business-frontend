import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.js";
import km from "../../src/i18n/km.js";
import { PERMISSION_GROUPS } from "../../src/config/permissions.js";

const flat = (object, prefix = "", out = {}) => {
  Object.entries(object).forEach(([key, value]) => (typeof value === "object" ? flat(value, `${prefix}${key}.`, out) : (out[`${prefix}${key}`] = value)));
  return out;
};
const texts = { en: flat(en), km: flat(km) };

const sources = (folder) =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === "i18n" ? [] : sources(file);
    return /\.jsx?$/.test(entry.name) ? [fs.readFileSync(file, "utf8")] : [];
  });

describe("translations", () => {
  it("has the same texts in English and Khmer", () => {
    expect(Object.keys(texts.km).sort()).toEqual(Object.keys(texts.en).sort());
  });

  it("uses the same values in both languages", () => {
    const values = (text) => [...new Set(text.match(/\{\w+\}/g) || [])].sort();
    const different = Object.keys(texts.en).filter((key) => values(texts.en[key]).join() !== values(texts.km[key]).join());
    expect(different).toEqual([]);
  });

  it("has a text for every key in the code", () => {
    const keys = new Set(sources(path.resolve("src")).flatMap((code) => [...code.matchAll(/\bt\(\s*"([\w.]+)"|\w+Key: "(\w+(?:\.\w+)+)"/g)].map((m) => m[1] || m[2])));
    expect(keys.size).toBeGreaterThan(300);
    expect([...keys].filter((key) => !(key in texts.en))).toEqual([]);
  });

  it("has a name for every permission", () => {
    PERMISSION_GROUPS.forEach((group) => {
      expect(en.roles.groups[group.key], group.key).toBeTruthy();
      group.abilities.forEach((ability) => expect(en.roles.abilities[ability], ability).toBeTruthy());
    });
  });
});
