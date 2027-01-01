import { describe, expect, it } from "vitest";
import { csvCell, toCsv, toInputDate } from "../../src/utils/format.js";
import { reportTable, toCsvText, toExcelXml, toHtmlDocument } from "../../src/utils/reportExport.js";

const t = (key) => key;
const table = { headers: ["Name", "Value"], rows: [["<b>A & B</b>", 5], ["=HYPERLINK(\"x\")", -1.5]], footer: [["Total", 3.5]] };

describe("CSV", () => {
  it("never writes a text that a spreadsheet runs as a formula", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("\t=1")).toBe("'\t=1");
  });

  it("keeps numbers, phone numbers and negative amounts", () => {
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("-5.25")).toBe("-5.25");
    expect(csvCell("+85512345678")).toBe("+85512345678");
  });

  it("quotes commas, quotes and new lines", () => {
    expect(toCsv([{ name: 'a "b", c', note: "x\ny" }])).toBe('name,note\r\n"a ""b"", c","x\ny"');
  });

  it("writes a report with its totals", () => {
    expect(toCsvText(table).split("\r\n")).toEqual(["Name,Value", "<b>A & B</b>,5", "\"'=HYPERLINK(\"\"x\"\")\",-1.5", "Total,3.5"]);
  });
});

describe("Excel, Word and PDF", () => {
  it("shows HTML in names as normal text", () => {
    const html = toHtmlDocument(table, { title: "<script>alert(1)</script>", subtitle: "a", footnote: "b" });
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("script, b")).toBeNull();
    expect(doc.querySelector("tbody td").textContent).toBe("<b>A & B</b>");
    expect(doc.querySelector("h1").textContent).toBe("<script>alert(1)</script>");
  });

  it("makes a valid Excel file, also with special characters", () => {
    const xml = new DOMParser().parseFromString(toExcelXml(table, "Profit & loss: [a/b] very long name for a sheet"), "text/xml");
    expect(xml.querySelector("parsererror")).toBeNull();
    const cells = [...xml.getElementsByTagName("Data")].map((d) => d.textContent);
    expect(cells).toContain("<b>A & B</b>");
    const name = xml.getElementsByTagName("Worksheet")[0].getAttribute("ss:Name");
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[\\/?*[\]:]/);
  });
});

describe("reportTable", () => {
  const series = [{ date: "2027-01-01", orders: 2, revenue: 10, cogs: 4, profit: 6 }, { date: "2027-01-02", orders: 1, revenue: 5, cogs: 2, profit: 3 }];
  const data = {
    sales: { series, orders: 3, revenue: 15, tax: 1.5, refunds: 2, refundCount: 1 },
    profit: { series, revenue: 15, cogs: 6, grossProfit: 9, expenses: 4, netProfit: 5 },
    inventory: { byCategory: [{ name: "Food", units: "3", value: 12 }], totalUnits: 3, stockValue: 12 },
    expenses: { total: 4, list: [{ reference: "EXP-1", date: "2027-01-01", category: "rent", status: "approved", amount: 4 }] },
  };

  it.each(["sales", "profit", "inventory", "expenses"])("%s: the rows add up to the total of the page", (tab) => {
    const { headers, rows, footer } = reportTable(tab, data, { t, money: (v) => v });
    const column = tab === "expenses" ? 4 : tab === "profit" ? 3 : 2;
    expect(rows.every((r) => r.length === headers.length)).toBe(true);
    expect(rows.reduce((sum, r) => sum + r[column], 0)).toBe(footer[0][column]);
  });

  it("uses the display currency for every amount", () => {
    const { footer } = reportTable("profit", data, { t, money: (v) => v * 4000 });
    expect(footer.at(-1).at(-1)).toBe(20000);
  });
});

describe("toInputDate", () => {
  it("does not move a calendar date to another day", () => {
    expect(toInputDate("2027-01-01")).toBe("2027-01-01");
  });
});
