import { useMemo, useState } from "react";
import { Ban, Banknote, PackageCheck, Pencil, Plus, ShoppingBag } from "lucide-react";
import { useI18n } from "../i18n/index.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useFormat } from "../context/CurrencyContext.jsx";
import { api, errorMessage } from "../services/api.js";
import { useAsync } from "../hooks/index.js";
import { formatRate } from "../services/currency.js";
import { ResourcePage, DetailList } from "../components/data-display/ResourcePage.jsx";
import { StatusBadge } from "../components/data-display/StatusBadge.jsx";
import { PurchaseFormModal } from "../components/purchases/PurchaseFormModal.jsx";
import { CancelPurchaseDialog, PayPurchaseDialog } from "../components/purchases/PurchaseDialogs.jsx";
import { Alert, Button, ConfirmDialog, useToast } from "../components/ui/index.js";
import { PAYMENT_LABEL } from "./OrdersPage.jsx";

/** All details of one purchase. The payments are only in the answer for one purchase. */
function PurchaseDetail({ row }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const { data, error } = useAsync(() => api.get("purchases", row.id), [row.id]);
  const purchase = data || row;
  // Historical amounts use the exchange rate captured when the purchase was recorded
  const c = (v) => fmt.currency(v, { rate: purchase.exchange_rate });
  const payments = purchase.payments || [];
  // Staff who only receive goods get no amounts from the server
  const seesCost = purchase.total != null;

  return (
    <div className="space-y-5">
      {error && <Alert variant="warning">{errorMessage(error, t)}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-fg">{purchase.number}</h3>
          <p className="text-sm text-fg-muted">{purchase.supplier_name}</p>
        </div>
        <div className="flex gap-2">
          <StatusBadge status={purchase.status} size="md" />
          <StatusBadge status={purchase.payment_status} size="md" />
        </div>
      </div>
      <DetailList
        items={[
          { label: t("common.createdAt"), value: fmt.date(purchase.created_at) },
          { label: t("purchases.expected"), value: fmt.date(purchase.expected_at) },
          { label: t("status.received"), value: purchase.received_at ? fmt.date(purchase.received_at) : null },
          { label: t("common.branch"), value: purchase.branch_name },
          { label: t("orders.exchangeRate"), value: purchase.exchange_rate ? t("currency.rate", { rate: formatRate(purchase.exchange_rate) }) : null },
          { label: t("common.note"), value: purchase.note },
        ]}
      />
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-xs uppercase tracking-wide text-fg-secondary">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">{t("common.product")}</th>
              <th className="px-3 py-2 text-right font-semibold">{t("common.quantity")}</th>
              {seesCost && <th className="px-3 py-2 text-right font-semibold">{t("purchases.unitCost")}</th>}
              {seesCost && <th className="px-3 py-2 text-right font-semibold">{t("common.total")}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {purchase.items.map((i, n) => (
              <tr key={`${i.product_id}-${n}`}>
                <td className="px-3 py-2">
                  <p className="font-medium text-fg">{i.name}</p>
                  <p className="font-mono text-xs text-fg-muted">{i.sku}</p>
                </td>
                <td className="px-3 py-2 text-right tabular">{i.qty}</td>
                {seesCost && <td className="px-3 py-2 text-right tabular">{c(i.cost)}</td>}
                {seesCost && <td className="px-3 py-2 text-right font-medium tabular">{c(i.line_total ?? i.qty * i.cost)}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-border bg-surface-muted">
            {seesCost && [
              ["common.total", purchase.total, true],
              ["purchases.amountPaid", purchase.amount_paid],
              ["purchases.amountDue", purchase.amount_due],
            ].map(([key, value, strong]) => (
              <tr key={key} className={strong ? "font-semibold text-fg" : "text-fg-secondary"}>
                <td colSpan={3} className="px-3 py-1.5 text-right">
                  {t(key)}
                </td>
                <td className="px-3 py-1.5 text-right tabular">{c(value)}</td>
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
      {payments.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-semibold text-fg">{t("purchases.payments")}</h4>
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 text-fg-secondary">
                  {fmt.dateTime(p.paid_at)} · {t(PAYMENT_LABEL[p.method] || "common.cash")}
                  {p.reference && ` · ${p.reference}`}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {p.status === "refunded" && <StatusBadge status="refunded" />}
                  <span className="font-medium tabular">{c(p.amount)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function PurchasesPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const seesCost = can("products.cost");
  const toast = useToast();
  const [refresh, setRefresh] = useState(0);
  const [revealId, setRevealId] = useState(null);
  // { type: "create" | "edit" | "pay" | "cancel" | "receive", row }
  const [dialog, setDialog] = useState(null);
  const [receiving, setReceiving] = useState(false);

  const reload = () => setRefresh((x) => x + 1);
  const close = () => setDialog(null);

  const receive = async () => {
    setReceiving(true);
    try {
      await api.receivePurchase(dialog.row.id);
      toast.success(t("purchases.receivedHint"));
    } catch (err) {
      toast.error(errorMessage(err, t));
    } finally {
      setReceiving(false);
      close();
      reload();
    }
  };

  const config = useMemo(
    () => ({
      resource: "purchases",
      itemKey: "purchases.item",
      titleKey: "purchases.title",
      descriptionKey: "purchases.subtitle",
      emptyTitleKey: "purchases.empty",
      emptyHintKey: "purchases.emptyHint",
      icon: ShoppingBag,
      viewSize: "lg",
      lookups: can("suppliers.view") ? ["suppliers"] : [],
      // Received goods and paid orders stay in the history. The server checks the same rule.
      archives: true,
      canDeleteRow: (r) => !r.archived_at && (r.status === "cancelled" || (r.status === "ordered" && !(r.amount_paid > 0))),
      columns: [
        { key: "id", labelKey: "common.id", sortable: true, render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
        {
          key: "number",
          labelKey: "purchases.number",
          primary: true,
          sortable: true,
          render: (r, { fmt }) => (
            <div>
              <p className="font-medium text-fg">{r.number}</p>
              <p className="text-xs text-fg-muted">{fmt.date(r.created_at)}</p>
            </div>
          ),
        },
        { key: "supplier_name", labelKey: "common.supplier" },
        { key: "branch_name", labelKey: "common.branch", hideOnMobile: true },
        { key: "items_count", labelKey: "common.items", align: "right", hideOnMobile: true, render: (r) => <span className="tabular">{r.items_count}</span> },
        seesCost && { key: "total", labelKey: "common.total", sortable: true, align: "right", render: (r, { fmt }) => <span className="font-semibold tabular">{fmt.currency(r.total, { rate: r.exchange_rate })}</span> },
        seesCost && { key: "amount_due", labelKey: "purchases.amountDue", align: "right", hideOnMobile: true, render: (r, { fmt }) => <span className={r.amount_due > 0 ? "text-warning-dark tabular" : "text-fg-muted tabular"}>{fmt.currency(r.amount_due, { rate: r.exchange_rate })}</span> },
        { key: "expected_at", labelKey: "purchases.expected", sortable: true, hideOnMobile: true, render: (r, { fmt }) => fmt.date(r.expected_at) },
        { key: "payment_status", labelKey: "common.paymentStatus", sortable: true, align: "center", render: (r) => <StatusBadge status={r.payment_status} /> },
        { key: "status", labelKey: "common.status", sortable: true, align: "center", render: (r) => <StatusBadge status={r.archived_at ? "archived" : r.status} /> },
      ].filter(Boolean),
      filters: [
        { key: "status", labelKey: "common.status", options: ["ordered", "received", "cancelled"].map((v) => ({ value: v, labelKey: `status.${v}` })) },
        { key: "payment_status", labelKey: "common.paymentStatus", options: ["unpaid", "partial", "paid", "refunded"].map((v) => ({ value: v, labelKey: `status.${v}` })) },
        ...(can("suppliers.view") ? [{ key: "supplier_id", labelKey: "common.supplier", optionsFrom: "suppliers" }] : []),
        { key: "archived", labelKey: "common.archive", options: [{ value: "1", labelKey: "status.archived" }] },
        { key: "from", labelKey: "common.from", type: "date" },
        { key: "to", labelKey: "common.to", type: "date" },
      ],
      rowActions: (row) => {
        const open = row.status === "ordered";
        return [
          open && { key: "receive", labelKey: "purchases.markReceived", icon: PackageCheck, permission: "purchases.update", onClick: () => setDialog({ type: "receive", row }) },
          // The edit form needs the old costs
          open && seesCost && { key: "edit", labelKey: "common.edit", icon: Pencil, permission: "purchases.update", onClick: () => setDialog({ type: "edit", row }) },
          row.amount_due > 0 && { key: "pay", labelKey: "purchases.pay", icon: Banknote, permission: ["purchases.approve", "payments.approve"], onClick: () => setDialog({ type: "pay", row }) },
          open && { key: "cancel", labelKey: "purchases.cancelTitle", icon: Ban, danger: true, separator: true, permission: "purchases.update", onClick: () => setDialog({ type: "cancel", row }) },
        ];
      },
      view: (row) => <PurchaseDetail row={row} />,
    }),
    [can, seesCost]
  );

  return (
    <>
      <ResourcePage
        config={config}
        refreshKey={refresh}
        revealId={revealId}
        headerActions={
          can("purchases.create") && (
            <Button leftIcon={Plus} onClick={() => setDialog({ type: "create" })}>
              {t("purchases.add")}
            </Button>
          )
        }
      />
      {dialog?.type === "create" && <PurchaseFormModal onClose={close} onSaved={(saved) => (saved?.id ? setRevealId(saved.id) : reload())} />}
      {dialog?.type === "edit" && <PurchaseFormModal purchase={dialog.row} onClose={close} onSaved={reload} />}
      {dialog?.type === "pay" && <PayPurchaseDialog purchase={dialog.row} onClose={close} onSaved={reload} />}
      {dialog?.type === "cancel" && <CancelPurchaseDialog purchase={dialog.row} onClose={close} onSaved={reload} />}
      <ConfirmDialog
        open={dialog?.type === "receive"}
        onClose={close}
        onConfirm={receive}
        loading={receiving}
        variant="primary"
        icon={PackageCheck}
        title={t("purchases.markReceived")}
        description={t("purchases.receiveConfirm", { number: dialog?.row?.number, branch: dialog?.row?.branch_name })}
        confirmLabel={t("purchases.markReceived")}
      />
    </>
  );
}
