import { toCsv } from "./format.js";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Text for HTML and XML. Names come from the database and may contain any character. */
export const escapeText = (value) =>
  String(value ?? "")
    // Control characters are not allowed in XML
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[&<>"']/g, (c) => ESCAPES[c]);

/**
 * The table of one report tab: the same numbers as on the page.
 * `money` changes a USD amount to the display currency.
 */
export function reportTable(tab, data, { t, money }) {
  const total = t("common.total");
  if (tab === "sales") {
    const s = data.sales;
    return {
      headers: [t("common.date"), t("reports.orders"), t("reports.revenue")],
      rows: s.series.map((r) => [r.date, Number(r.orders), money(r.revenue)]),
      footer: [
        [total, Number(s.orders), money(s.revenue)],
        [t("reports.taxCollected"), "", money(s.tax)],
        [t("reports.refunds"), Number(s.refundCount) || 0, money(s.refunds)],
        // Exact in riel: one rounding is often less than a cent
        ...(s.cashRoundingRiel ? [[`${t("pos.cashRounding")} (KHR)`, "", Number(s.cashRoundingRiel)]] : []),
      ],
    };
  }
  if (tab === "profit") {
    const p = data.profit;
    return {
      headers: [t("common.date"), t("reports.revenue"), t("reports.cogs"), t("reports.grossProfit")],
      rows: p.series.map((r) => [r.date, money(r.revenue), money(r.cogs), money(r.profit)]),
      footer: [
        [total, money(p.revenue), money(p.cogs), money(p.grossProfit)],
        [t("reports.totalExpenses"), "", "", money(p.expenses)],
        [t("reports.netProfit"), "", "", money(p.netProfit)],
      ],
    };
  }
  if (tab === "inventory") {
    const i = data.inventory;
    // Without the permission for cost prices there is no stock value
    if (i.stockValue == null) return { headers: [t("common.category"), t("inventory.totalUnits")], rows: i.byCategory.map((r) => [r.name, Number(r.units)]), footer: [[total, Number(i.totalUnits)]] };
    return {
      headers: [t("common.category"), t("inventory.totalUnits"), t("inventory.stockValue")],
      rows: i.byCategory.map((r) => [r.name, Number(r.units), money(r.value)]),
      footer: [[total, Number(i.totalUnits), money(i.stockValue)]],
    };
  }
  const e = data.expenses;
  return {
    headers: [t("common.reference"), t("common.date"), t("common.category"), t("common.status"), t("common.amount")],
    rows: e.list.map((r) => [r.reference, String(r.date).slice(0, 10), t(`expenses.cat.${r.category}`), t(`status.${r.status}`), money(r.amount)]),
    footer: [[total, "", "", "", money(e.total)]],
  };
}

export function toCsvText({ headers, rows, footer }) {
  // Two columns could have the same name in a translation: use the position as key
  return toCsv([headers, ...rows, ...footer].map((cells) => ({ ...cells })), { header: false });
}

const htmlRow = (cells, tag) =>
  `<tr>${cells.map((c) => `<${tag}${typeof c === "number" ? ' class="n"' : ""}>${escapeText(typeof c === "number" ? c.toLocaleString("en-US") : c)}</${tag}>`).join("")}</tr>`;

/** A full page for printing, "save as PDF" and Word. */
export function toHtmlDocument(table, { title, subtitle, footnote, lang = "en" }) {
  return [
    `<!DOCTYPE html><html lang="${escapeText(lang)}"><head><meta charset="UTF-8"><title>${escapeText(title)}</title><style>`,
    "body{font-family:'Kantumruy Pro','Noto Sans Khmer','Khmer OS',Arial,sans-serif;padding:32px;color:#222}",
    "h1{font-size:20px;margin:0 0 4px}p{color:#555;font-size:12px;margin:0 0 16px}",
    "table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:7px 9px;border:1px solid #ccc;text-align:left}",
    "th{background:#f0f2f7}.n{text-align:right}tfoot td{font-weight:bold}",
    "</style></head><body>",
    `<h1>${escapeText(title)}</h1><p>${escapeText(subtitle)}</p>`,
    `<table><thead>${htmlRow(table.headers, "th")}</thead><tbody>${table.rows.map((r) => htmlRow(r, "td")).join("")}</tbody>`,
    `<tfoot>${table.footer.map((r) => htmlRow(r, "td")).join("")}</tfoot></table>`,
    `<p style="margin-top:16px">${escapeText(footnote)}</p></body></html>`,
  ].join("");
}

/** Excel 2003 XML. Excel and LibreOffice open it as a normal sheet. */
export function toExcelXml(table, sheetName) {
  const cell = (c) => `<Cell><Data ss:Type="${typeof c === "number" ? "Number" : "String"}">${escapeText(c)}</Data></Cell>`;
  // Excel does not accept these characters in a sheet name, and at most 31 characters
  const name = escapeText(String(sheetName).replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  return [
    '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    `<Worksheet ss:Name="${name}"><Table>`,
    ...[table.headers, ...table.rows, ...table.footer].map((r) => `<Row>${r.map(cell).join("")}</Row>`),
    "</Table></Worksheet></Workbook>",
  ].join("");
}

export function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Print without a new window, so a popup blocker cannot stop it. Scripts cannot run in the frame. */
export function printHtml(html) {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  frame.onload = () => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
