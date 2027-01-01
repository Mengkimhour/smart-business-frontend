import { useMemo, useState } from "react";
import { Receipt, Wallet, Clock, PieChart } from "lucide-react";
import { useI18n } from "../i18n/index.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useFormat } from "../context/CurrencyContext.jsx";
import { api } from "../services/api.js";
import { useAsync } from "../hooks/index.js";
import { toInputDate } from "../utils/format.js";
import { CURRENCIES, formatAmount } from "../services/currency.js";
import { ResourcePage } from "../components/data-display/ResourcePage.jsx";
import { StatCard } from "../components/data-display/StatCard.jsx";
import { StatusBadge } from "../components/data-display/StatusBadge.jsx";
import { Badge } from "../components/ui/index.js";
import { MAX_AMOUNT } from "../config/limits.js";
import { PAYMENT_LABEL } from "./OrdersPage.jsx";

export const EXPENSE_CATEGORIES = ["rent", "utilities", "salaries", "marketing", "transport", "supplies", "maintenance", "other"];

export default function ExpensesPage() {
  const { t } = useI18n();
  const fmt = useFormat();
  const { can, user } = useAuth();
  const canApprove = can("expenses.approve");
  const display = fmt.money.display;
  const [tick, setTick] = useState(0);
  const stats = useAsync(() => api.expensesSummary({ range: "thisMonth" }), [tick]);
  const s = stats.data;

  const config = useMemo(
    () => ({
      resource: "expenses",
      itemKey: "expenses.item",
      titleKey: "expenses.title",
      descriptionKey: "expenses.subtitle",
      addLabelKey: "expenses.add",
      emptyTitleKey: "expenses.empty",
      emptyHintKey: "expenses.emptyHint",
      icon: Receipt,
      lookups: ["branches"],
      // An approved or rejected expense can be changed only by a user who may approve
      canEditRow: (r) => canApprove || r.status === "pending",
      columns: [
        { key: "id", labelKey: "common.id", sortable: true, render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
        {
          key: "reference",
          labelKey: "common.reference",
          primary: true,
          sortable: true,
          render: (r, { fmt: f }) => (
            <div>
              <p className="font-medium text-fg">{r.reference}</p>
              <p className="text-xs text-fg-muted">{f.date(r.date)}</p>
            </div>
          ),
        },
        { key: "category", labelKey: "common.category", sortable: true, align: "center", render: (r) => <Badge variant="neutral">{t(`expenses.cat.${r.category}`)}</Badge> },
        { key: "note", labelKey: "common.note", hideOnMobile: true, render: (r) => <span className="line-clamp-1 max-w-[260px] text-fg-secondary">{r.note || "—"}</span> },
        { key: "amount", labelKey: "common.amount", sortable: true, align: "right", render: (r, { fmt: f }) => (
            <div className="tabular">
              <p className="font-semibold">{f.currency(r.amount, { rate: r.exchange_rate })}</p>
              {r.currency && r.currency !== f.money.display && <p className="text-xs text-fg-muted">{formatAmount(r.amount_in_currency, r.currency)}</p>}
            </div>
          ) },
        { key: "payment_method", labelKey: "common.paymentMethod", hideOnMobile: true, render: (r) => t(PAYMENT_LABEL[r.payment_method] || "common.cash") },
        { key: "branch_name", labelKey: "common.branch", hideOnMobile: true },
        { key: "user_name", labelKey: "expenses.paidBy", hideOnMobile: true },
        { key: "status", labelKey: "common.status", sortable: true, align: "center", render: (r) => <StatusBadge status={r.status} /> },
      ],
      filters: [
        { key: "category", labelKey: "common.category", options: EXPENSE_CATEGORIES.map((c) => ({ value: c, labelKey: `expenses.cat.${c}` })) },
        {
          key: "status",
          labelKey: "common.status",
          options: [
            { value: "approved", labelKey: "status.approved" },
            { value: "pending", labelKey: "status.pending" },
            { value: "rejected", labelKey: "status.rejected" },
          ],
        },
        { key: "from", labelKey: "common.from", type: "date" },
        { key: "to", labelKey: "common.to", type: "date" },
      ],
      // An approved expense is part of the reports of its month
      canDeleteRow: (r) => r.status !== "approved",
      form: {
        // The amount is typed in the chosen currency. The server changes it to USD.
        defaults: { payment_method: "cash", date: toInputDate(), category: "", currency: display, branch_id: user?.branch_id ?? "", ...(canApprove ? { status: "approved" } : {}) },
        toPayload: ({ amount_in_currency: amount, ...payload }) => ({ ...payload, amount }),
        sections: [
          {
            fields: [
              { name: "category", labelKey: "expenses.categoryLabel", type: "select", required: true, options: EXPENSE_CATEGORIES.map((c) => ({ value: c, labelKey: `expenses.cat.${c}` })) },
              { name: "date", labelKey: "common.date", type: "date", required: true },
              { name: "amount_in_currency", labelKey: "common.amount", type: "number", required: true, min: 0.01, max: MAX_AMOUNT },
              { name: "currency", labelKey: "orders.currency", type: "select", required: true, options: Object.values(CURRENCIES).map((c) => ({ value: c.code, label: `${c.code} (${c.symbol})` })) },
              { name: "branch_id", labelKey: "common.branch", type: "select", optionsFrom: "branches" },
              {
                name: "payment_method",
                labelKey: "common.paymentMethod",
                type: "select",
                required: true,
                options: [
                  { value: "cash", labelKey: "common.cash" },
                  { value: "bank_transfer", labelKey: "common.bankTransfer" },
                  { value: "card", labelKey: "common.card" },
                ],
              },
              ...(canApprove ? [{ name: "status", labelKey: "common.status", type: "select", required: true, options: ["approved", "pending", "rejected"].map((v) => ({ value: v, labelKey: `status.${v}` })) }] : []),
              { name: "note", labelKey: "common.note", type: "textarea", col: 2 },
            ],
          },
        ],
      },
    }),
    [t, canApprove, display, user?.branch_id]
  );

  return (
    <ResourcePage config={config} onDataChange={() => setTick((x) => x + 1)}>
      <div className="stagger mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard loading={stats.loading && !s} label={`${t("expenses.total")} · ${t("expenses.thisMonth")}`} value={fmt.currency(s?.total)} icon={Wallet} tone="danger" />
        <StatCard loading={stats.loading && !s} label={`${t("common.items")} · ${t("expenses.thisMonth")}`} value={fmt.number(s?.count)} icon={Clock} tone="neutral" hint={s?.pending ? `${t("status.pending")}: ${fmt.currency(s.pending)}` : undefined} />
        <StatCard loading={stats.loading && !s} label={t("reports.expensesByCategory")} value={s?.byCategory?.[0] ? t(`expenses.cat.${s.byCategory[0].name}`) : "—"} icon={PieChart} tone="info" hint={s?.byCategory?.[0] ? fmt.currency(s.byCategory[0].value) : undefined} />
      </div>
    </ResourcePage>
  );
}
