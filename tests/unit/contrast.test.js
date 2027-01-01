import fs from "node:fs";
import { describe, expect, test } from "vitest";
import { NAVBAR_PRESETS, SIDEBAR_PRESETS, autoColors } from "../../src/config/layoutThemes.js";

/** WCAG 2.1 AA: normal text needs a contrast of 4.5 */
const AA = 4.5;
const css = fs.readFileSync("src/index.css", "utf8");

function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
const luminance = (color) => {
  const [r, g, b] = color.map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** "#rrggbb" or "rgb(r g b / a)" on a background */
function on(color, background) {
  if (color.startsWith("#")) return rgb(color);
  const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
  return [r, g, b].map((v, i) => v * a + background[i] * (1 - a));
}
const mix = (a, b, share) => a.map((v, i) => v * share + b[i] * (1 - share));

/** The first value of a token is the light theme, the second one the dark theme */
function token(name, theme) {
  const values = [...css.matchAll(new RegExp(`^\\s*--${name}: (#[0-9a-f]{6});`, "gm"))].map((m) => m[1]);
  expect(values, name).toHaveLength(2);
  return rgb(values[theme === "light" ? 0 : 1]);
}

describe.each(["light", "dark"])("%s theme", (theme) => {
  const backgrounds = ["bg", "surface", "surface-muted", "surface-elevated", "surface-hover"];
  test.each(["fg", "fg-secondary", "fg-muted"])("%s is readable on every background", (text) => {
    for (const background of backgrounds) expect(contrast(token(text, theme), token(background, theme)), background).toBeGreaterThanOrEqual(AA);
  });

  test("a placeholder is readable in a field", () => {
    expect(contrast(token("fg-placeholder", theme), token("surface", theme))).toBeGreaterThanOrEqual(AA);
  });
});

const coloured = (presets) => Object.entries(presets).filter(([, p]) => p.colors.bg);

test.each(coloured(SIDEBAR_PRESETS))("sidebar colours %s", (_, { colors }) => {
  const bg = rgb(colors.bg);
  for (const text of ["text", "muted"]) expect(contrast(on(colors[text], bg), bg), text).toBeGreaterThanOrEqual(AA);
  const active = on(colors.activeBg, bg);
  expect(contrast(on(colors.activeText, active), active), "active").toBeGreaterThanOrEqual(AA);
  expect(contrast(on(colors.text, bg), on(colors.hoverBg, bg)), "hover").toBeGreaterThanOrEqual(AA);
});

test.each(coloured(NAVBAR_PRESETS))("navbar colours %s", (_, { colors }) => {
  const bg = rgb(colors.bg);
  const text = rgb(colors.text);
  expect(contrast(text, bg)).toBeGreaterThanOrEqual(AA);
  // The quiet text is 72% of the text colour (LayoutThemeContext.jsx)
  expect(contrast(mix(text, bg, 0.72), bg), "muted").toBeGreaterThanOrEqual(AA);
});

test.each(["#ffffff", "#f4f6fa", "#0f172a", "#14532d", "#2d4a9e", "#16a34a", "#f59e0b"])("own background %s gets readable colours", (bg) => {
  const colors = autoColors({ bg });
  for (const text of ["text", "muted"]) expect(contrast(on(colors[text], rgb(bg)), rgb(bg)), text).toBeGreaterThanOrEqual(AA);
});
