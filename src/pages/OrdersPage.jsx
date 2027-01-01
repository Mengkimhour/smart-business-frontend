import { useMemo, useState } from "react";
import { ClipboardList, CheckCircle2, BadgeDollarSign, Ban, MessageSquareWarning, RotateCcw, ShieldQuestion, Undo2 } from "lucide-react";
import { useI18n } from "../i18n/index.jsx";
import { formatAmount, formatRate } from "../services/currency.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useFormat } from "../context/CurrencyContext.jsx";
import { api, errorMessage } from "../services/api.js";
import { useAsync } from "../hooks/index.js";
import { ResourcePage, DetailList } from "../components/data-display/ResourcePage.jsx";
import { StatusBadge } from "../components/data-display/StatusBadge.jsx";
import { RefundDialog } from "../components/orders/RefundDialog.jsx";
import { CancelOrderDialog, ConfirmRefundDialog, DecideCancellationDialog, hasMoney, MarkPaidDialog, PaymentReviewDialog } from "../components/orders/PaymentDialogs.jsx";
import { Alert, Button, useToast } from "../components/ui/index.js";

/** "qr" is only for old records: Bakong KHQR cannot be chosen any more. */
export const PAYMENT_LABEL = { cash: "common.cash", card: "common.card", bank_transfer: "common.bankTransfer", qr: "common.oldQr" };

/** Refunds of one order, with the button to confirm a bank refund. */
function OrderRefunds({ order, t, fmt, onChanged }) {
  const { can } = useAuth();
  const [confirming, setConfirming] = useState(null);
  const { data, reload } = useAsync(() => api.list("refunds", { perPage: 100, filters: { sale_id: order.id } }), [order.id]);
  const money = (v) => fmt.currency(v, { currency: order.currency, rate: order.exchange_rate });
  if (!data?.data.length) return null;
  return (
    <section>
      <h4 className="mb-2 text-sm font-semibold text-fg">{t("refunds.history")}</h4>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {data.data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-fg">
                {r.number} · <span className="tabular">{money(r.total)}</span>
              </p>
              <p className="text-xs text-fg-muted">
                {fmt.dateTime(r.created_at)} · {t(PAYMENT_LABEL[r.method] || "common.cash")} · {r.reason}
              </p>
              <p className="text-xs text-fg-muted">{r.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={r.status} />
              {r.status === "recorded" && can("refunds.approve") && (
                <Button size="xs" variant="outline" onClick={() => setConfirming(r)}>
                  {t("common.confirm")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {confirming && (
        <ConfirmRefundDialog
          refund={confirming}
          amount={money(confirming.total)}
          onClose={() => setConfirming(null)}
          onSaved={() => {
            reload();
            onChanged?.();
          }}
        />
      )}
    </section>
  );
}

/** The status, and below it what still has to be done. */
function BadgeStack({ status, note }) {
  return (
    <span className="inline-flex flex-col items-center gap-1">
      <StatusBadge status={status} />
      {note && <StatusBadge status={note} />}
    </span>
  );
}

export function OrderDetails({ order, t, fmt, onChanged }) {
  const { can } = useAuth();
  // Historical amounts always use the exchange rate captured at the time of sale
  const c = (v) => fmt.currency(v, { rate: order.exchange_rate });
  const request = order.cancellation_request;
  return (
    <div className="space-y-5">
      {request && (
        <Alert variant="warning" title={t("orders.requestedBy", { name: request.requested_by || "—" })}>
          {request.reason} · {fmt.dateTime(request.requested_at)}
        </Alert>
      )}
      {order.status === "cancelled" && (
        <Alert variant="danger" title={t("orders.cancelledBy", { name: order.cancelled_by || "—" })}>
          {[order.cancel_reason, order.cancelled_at && fmt.dateTime(order.cancelled_at)].filter(Boolean).join(" · ")}
        </Alert>
      )}
      {order.refund_unconfirmed && <Alert variant="warning">{t("orders.refundUnconfirmedHint")}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-fg">{order.number}</h3>
          <p className="text-sm text-fg-muted">{fmt.dateTime(order.created_at)}</p>
        </div>
        <div className="flex gap-2">
          <StatusBadge status={order.status} size="md" />
          <StatusBadge status={order.payment_status} size="md" />
        </div>
      </div>
      <DetailList
        items={[
          { label: t("common.customer"), value: order.customer_name || t("customers.walkIn") },
          { label: t("orders.soldBy"), value: order.user_name },
          { label: t("common.branch"), value: order.branch_name },
          { label: t("common.paymentMethod"), value: t(PAYMENT_LABEL[order.payment_method] || "common.cash") },
          { label: t("orders.currency"), value: order.currency || "USD" },
          { label: t("orders.exchangeRate"), value: order.exchange_rate ? t("currency.rate", { rate: formatRate(order.exchange_rate) }) : null },
          { label: t("orders.paidAt"), value: order.paid_at ? fmt.dateTime(order.paid_at) : null },
          ...(order.approved_by ? [{ label: t("orders.approvedBy"), value: order.approved_by }] : []),
        ]}
      />
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-xs uppercase tracking-wide text-fg-secondary">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">{t("common.product")}</th>
              <th className="px-3 py-2 text-right font-semibold">{t("common.quantity")}</th>
              <th className="hidden px-3 py-2 text-right font-semibold sm:table-cell">{t("common.price")}</th>
              <th className="px-3 py-2 text-right font-semibold">{t("common.total")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {order.items.map((i) => (
              <tr key={i.id}>
                <td className="px-3 py-2">
                  <p className="font-medium text-fg">{i.name}</p>
                  <p className="font-mono text-xs text-fg-muted">{i.sku}</p>
                </td>
                <td className="px-3 py-2 text-right tabular">{i.qty}</td>
                <td className="hidden px-3 py-2 text-right tabular sm:table-cell">{c(i.price)}</td>
                <td className="px-3 py-2 text-right font-medium tabular">{c(i.qty * i.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
        <div className="flex justify-between">
          <dt className="text-fg-secondary">{t("common.subtotal")}</dt>
          <dd className="tabular">{c(order.subtotal)}</dd>
        </div>
        {order.discount > 0 && (
          <div className="flex justify-between">
            <dt className="text-fg-secondary">
              {t("common.discount")}
              {order.discount_percent > 0 && ` (${order.discount_percent}%)`}
            </dt>
            <dd className="text-success-dark tabular">−{c(order.discount)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-fg-secondary">{t("common.tax")}</dt>
          <dd className="tabular">{c(order.tax)}</dd>
        </div>
        <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-fg">
          <dt>{t("common.total")}</dt>
          <dd className="tabular">{c(order.total)}</dd>
        </div>
        {!!order.cash_rounding && (
          <>
            <div className="flex justify-between text-fg-secondary">
              <dt>{t("pos.cashRounding")}</dt>
              <dd className="tabular">{formatAmount(order.cash_rounding, order.currency, { sign: true })}</dd>
            </div>
            <div className="flex justify-between font-medium text-fg">
              <dt>{t("pos.toPay")}</dt>
              <dd className="tabular">{formatAmount(order.payable_in_currency, order.currency)}</dd>
            </div>
          </>
        )}
        {order.refunded_total > 0 && (
          <div className="flex justify-between">
            <dt className="text-fg-secondary">{t("refunds.refunded")}</dt>
            <dd className="text-danger tabular">−{c(order.refunded_total)}</dd>
          </div>
        )}
      </dl>
      {order.refunded_total > 0 && can("refunds.view") && <OrderRefunds order={order} t={t} fmt={fmt} onChanged={onChanged} />}
    </div>
  );
}

export default function OrdersPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const format = useFormat();
  const toast = useToast();
  const canReview = can(["payments.approve", "payments.reject"]);
  const [refresh, setRefresh] = useState(0);
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);
  const amountOf = (row) => format.currency(row.total, { currency: row.currency, rate: row.exchange_rate });
  const reload = () => setRefresh((x) => x + 1);

  const run = async (request) => {
    try {
      const result = await request();
      toast.success(t("orders.statusUpdated"));
      return result;
    } catch (err) {
      toast.error(errorMessage(err, t), { duration: 8000 });
      return null;
    } finally {
      reload();
    }
  };

  const config = useMemo(
    () => ({
      resource: "orders",
      itemKey: "orders.item",
      titleKey: "orders.title",
      descriptionKey: "orders.subtitle",
      emptyTitleKey: "orders.empty",
      emptyHintKey: "orders.emptyHint",
      icon: ClipboardList,
      viewSize: "lg",
      canDelete: can("orders.delete"),
      archives: true,
      // Every other order is still in use
      canDeleteRow: (r) => r.status === "cancelled" && !r.archived_at,
      columns: [
        { key: "id", labelKey: "common.id", sortable: true, render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
        {
          key: "number",
          labelKey: "orders.number",
          primary: true,
          sortable: true,
          render: (r, { fmt }) => (
            <div>
              <p className="font-medium text-fg">{r.number}</p>
              <p className="text-xs text-fg-muted">{fmt.dateTime(r.created_at)}</p>
            </div>
          ),
        },
        { key: "customer_name", labelKey: "common.customer", render: (r) => r.customer_name || <span className="text-fg-muted">{t("customers.walkIn")}</span> },
        { key: "items_count", labelKey: "common.items", align: "right", hideOnMobile: true, render: (r) => <span className="tabular">{r.items_count}</span> },
        { key: "total", labelKey: "common.total", sortable: true, align: "right", render: (r, { fmt }) => <span className="font-semibold tabular">{fmt.currency(r.total, { rate: r.exchange_rate })}</span> },
        { key: "payment_method", labelKey: "common.paymentMethod", hideOnMobile: true, render: (r) => t(PAYMENT_LABEL[r.payment_method] || "common.cash") },
        { key: "payment_status", labelKey: "common.paymentStatus", align: "center", render: (r) => <BadgeStack status={r.payment_status} note={r.refund_unconfirmed && "refund_unconfirmed"} /> },
        { key: "status", labelKey: "common.status", sortable: true, align: "center", render: (r) => <BadgeStack status={r.status} note={r.archived_at ? "archived" : r.cancellation_request && "cancellation_requested"} /> },
        { key: "user_name", labelKey: "orders.soldBy", hideOnMobile: true },
      ],
      filters: [
        {
          key: "status",
          labelKey: "common.status",
          options: [
            { value: "completed", labelKey: "status.completed" },
            { value: "pending", labelKey: "status.pending" },
            { value: "cancelled", labelKey: "status.cancelled" },
          ],
        },
        {
          key: "payment_status",
          labelKey: "common.paymentStatus",
          options: [
            { value: "paid", labelKey: "status.paid" },
            { value: "unpaid", labelKey: "status.unpaid" },
            { value: "partial", labelKey: "status.partial" },
            { value: "partially_refunded", labelKey: "status.partially_refunded" },
            { value: "refunded", labelKey: "status.refunded" },
          ],
        },
        ...(canReview ? [{ key: "payment_review", labelKey: "payments.review", options: [{ value: "1", labelKey: "status.needs_review" }] }] : []),
        { key: "cancellation_requested", labelKey: "orders.cancellations", options: [{ value: "1", labelKey: "status.cancellation_requested" }] },
        { key: "archived", labelKey: "common.archive", options: [{ value: "1", labelKey: "status.archived" }] },
        { key: "from", labelKey: "common.from", type: "date" },
        { key: "to", labelKey: "common.to", type: "date" },
      ],
      rowActions: (row) => {
        // An old QR payment without a final result: a manager compares it with the bank
        const review = row.payment_unresolved;
        const open = row.status !== "cancelled" && !(row.refunded_total > 0) && !review;
        const request = row.cancellation_request;
        // Only a manager cancels a paid order. Everybody else who sells can ask for it.
        const canCancel = can("orders.cancel") || (!hasMoney(row) && can("orders.update"));
        return [
          review && canReview && { key: "review", labelKey: "payments.reviewTitle", icon: ShieldQuestion, onClick: () => setDialog({ type: "review", row }) },
          row.payment_status === "unpaid" && !review && row.status !== "cancelled" && { key: "paid", labelKey: "orders.markPaid", icon: BadgeDollarSign, permission: "orders.approve", onClick: () => setDialog({ type: "paid", row }) },
          row.status === "pending" && row.payment_status === "paid" && { key: "complete", labelKey: "orders.markCompleted", icon: CheckCircle2, permission: "orders.update", onClick: () => run(() => api.updateOrder(row.id, { status: "completed" })) },
          row.status === "completed" && ["paid", "partially_refunded"].includes(row.payment_status) && { key: "refund", labelKey: "refunds.action", icon: RotateCcw, permission: "refunds.create", onClick: () => setDialog({ type: "refund", row }) },
          open && request && can("orders.cancel") && { key: "approveCancel", labelKey: "orders.approveCancel", icon: Ban, danger: true, separator: true, onClick: () => setDialog({ type: "approveCancel", row }) },
          open && request && can("orders.cancel") && { key: "rejectCancel", labelKey: "orders.rejectCancel", icon: Undo2, onClick: () => setDialog({ type: "rejectCancel", row }) },
          open && !request && canCancel && { key: "cancel", labelKey: "orders.cancelOrder", icon: Ban, danger: true, separator: true, onClick: () => setDialog({ type: "cancel", row }) },
          open && !request && !canCancel && { key: "requestCancel", labelKey: "orders.requestCancel", icon: MessageSquareWarning, separator: true, permission: ["orders.update", "sales.create"], onClick: () => setDialog({ type: "requestCancel", row }) },
        ].filter(Boolean);
      },
      view: (row, { t: tt, fmt }) => <OrderDetails order={row} t={tt} fmt={fmt} onChanged={reload} />,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can, t]
  );

  return (
    <>
      <ResourcePage config={config} refreshKey={refresh} />
      {["cancel", "requestCancel"].includes(dialog?.type) && <CancelOrderDialog order={dialog.row} amount={amountOf(dialog.row)} request={dialog.type === "requestCancel"} onClose={closeDialog} onSaved={reload} />}
      {["approveCancel", "rejectCancel"].includes(dialog?.type) && <DecideCancellationDialog order={dialog.row} amount={amountOf(dialog.row)} approve={dialog.type === "approveCancel"} onClose={closeDialog} onSaved={reload} />}
      {dialog?.type === "refund" && <RefundDialog order={dialog.row} onClose={closeDialog} onSaved={reload} />}
      {dialog?.type === "paid" && <MarkPaidDialog order={dialog.row} amount={amountOf(dialog.row)} onClose={closeDialog} onSaved={reload} />}
      {dialog?.type === "review" && <PaymentReviewDialog order={dialog.row} onClose={closeDialog} onSaved={reload} />}
    </>
  );
}
