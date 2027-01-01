import { useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { api, errorMessage, requestKey } from "../../services/api.js";
import { roundTo } from "../../services/currency.js";
import { cleanQty, refundPreview } from "../../services/saleTotals.js";
import { useAsync } from "../../hooks/index.js";
import { Alert, Button, Checkbox, ErrorState, Field, Input, Modal, Select, Skeleton, useToast } from "../ui/index.js";

/** The first choice in the form. An old QR sale was paid to the bank account, so the money goes back from there. */
const NEW_METHOD = { cash: "cash", card: "card", bank_transfer: "bank_transfer", qr: "bank_transfer" };

export function RefundDialog({ order, onClose, onSaved }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const toast = useToast();
  const { data: options, loading, error: loadError, reload } = useAsync(() => api.refundOptions(order.id), [order.id]);
  const [chosen, setChosen] = useState({});
  const [method, setMethod] = useState(NEW_METHOD[order.payment_method] || "cash");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  // Sending the same refund twice (double click, slow network) saves it once
  const key = useRef(requestKey());

  const money = (v) => fmt.currency(v, { currency: order.currency, rate: order.exchange_rate });
  const left = (i) => roundTo(i.qty - i.refunded_qty, 3);
  const set = (id, patch) => {
    key.current = requestKey();
    setChosen((c) => ({ ...c, [id]: { qty: 0, restock: true, ...c[id], ...patch } }));
  };
  const items = useMemo(() => Object.entries(chosen).filter(([, v]) => v.qty > 0), [chosen]);
  const total = options ? refundPreview(options, chosen) : 0;

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!items.length) return setError(t("refunds.chooseItems"));
    if (!reason.trim()) return setError(t("refunds.reasonRequired"));
    setSaving(true);
    setError(null);
    try {
      const refund = await api.createRefund(order.id, {
        items: items.map(([id, v]) => ({ sale_item_id: Number(id), qty: v.qty, restock: v.restock })),
        method,
        reason: reason.trim(),
        external_reference: reference.trim() || null,
        idempotency_key: key.current,
      });
      toast.success(t(refund.status === "confirmed" ? "refunds.saved" : "refunds.savedToConfirm", { number: refund.number, amount: money(refund.total) }));
      onSaved?.(refund);
      onClose();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      closeOnOverlay={false}
      size="lg"
      title={t("refunds.title", { number: order.number })}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving} className="w-full sm:w-auto">
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="refund-form" variant="danger" loading={saving} disabled={!options?.refundable || !items.length} className="w-full sm:w-auto">
            {t("refunds.submit", { amount: money(total) })}
          </Button>
        </>
      }
    >
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : loadError ? (
        <ErrorState compact error={loadError} onRetry={reload} />
      ) : !options.refundable ? (
        <Alert variant="warning">{t("refunds.notRefundable")}</Alert>
      ) : (
        <form id="refund-form" onSubmit={submit} noValidate className="space-y-4">
          {error && <Alert variant="danger">{error}</Alert>}
          <div className="flex justify-end">
            <Button variant="link" size="sm" onClick={() => options.items.forEach((i) => set(i.sale_item_id, { qty: left(i) }))}>
              {t("refunds.selectAll")}
            </Button>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {options.items.map((i) => (
              <li key={i.sale_item_id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">{i.name}</p>
                  <p className="text-xs text-fg-muted tabular">
                    {money(i.price)} × {i.qty}
                    {i.refunded_qty > 0 && ` · ${t("refunds.alreadyReturned", { count: i.refunded_qty })}`}
                  </p>
                </div>
                <Checkbox label={t("refunds.restock")} checked={chosen[i.sale_item_id]?.restock ?? true} onChange={(e) => set(i.sale_item_id, { restock: e.target.checked })} disabled={left(i) <= 0} />
                <div className="w-24">
                  <Input
                    type="number"
                    inputMode="decimal"
                    size="sm"
                    min={0}
                    max={left(i)}
                    step="any"
                    disabled={left(i) <= 0}
                    value={chosen[i.sale_item_id]?.qty || ""}
                    placeholder={`0 / ${left(i)}`}
                    onChange={(e) => set(i.sale_item_id, { qty: Math.min(left(i), cleanQty(e.target.value)) })}
                    aria-label={`${t("refunds.returnQty")}: ${i.name}`}
                  />
                </div>
              </li>
            ))}
          </ul>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("refunds.method")} htmlFor="refund-method" required hint={method === "cash" ? t("refunds.cashHint") : t("refunds.bankHint")}>
              <Select
                id="refund-method"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                options={[
                  { value: "cash", label: t("common.cash") },
                  { value: "card", label: t("common.card") },
                  { value: "bank_transfer", label: t("common.bankTransfer") },
                ]}
              />
            </Field>
            {method !== "cash" && (
              <Field label={`${t("common.reference")} (${t("common.optional")})`} htmlFor="refund-reference">
                <Input id="refund-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            )}
          </div>
          <Field label={t("refunds.reason")} htmlFor="refund-reason" required>
            <Input id="refund-reason" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("refunds.reasonPlaceholder")} />
          </Field>
        </form>
      )}
    </Modal>
  );
}
