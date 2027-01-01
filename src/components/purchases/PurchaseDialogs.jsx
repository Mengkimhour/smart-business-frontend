import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { api } from "../../services/api.js";
import { Alert, Checkbox, Field, FormDialog, Input, Select, Textarea, useSubmit, useToast } from "../ui/index.js";
import { PURCHASE_PAYMENT_METHODS } from "./PurchaseFormModal.jsx";

/** Record money that was paid to the supplier. */
export function PayPurchaseDialog({ purchase, onClose, onSaved }) {
  const { t } = useI18n();
  const { money } = useFormat();
  const toast = useToast();
  // Show and convert with the rate of the purchase, so the open amount is the same as in the list
  const rate = purchase.exchange_rate;
  const due = money.fromBase(purchase.amount_due, { rate });
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const { saving, error, setError, run } = useSubmit(onClose, onSaved);

  return (
    <FormDialog
      formId="pay-purchase-form"
      title={t("purchases.pay")}
      description={`${purchase.number} · ${t("purchases.amountDue")}: ${money.format(purchase.amount_due, { rate })}`}
      submitLabel={t("common.save")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        const typed = Number(amount);
        if (!(typed > 0) || typed > due) return setError(t("purchases.payAmountError"));
        run(async () => {
          const usd = typed === due ? purchase.amount_due : money.toBase(typed, { rate });
          const saved = await api.payPurchase(purchase.id, { amount: usd, method, reference: reference.trim() || null });
          toast.success(t("purchases.paymentSaved"));
          return saved;
        });
        return undefined;
      }}
    >
      <Field label={`${t("common.amount")} (${money.display})`} htmlFor="pp-amount" required>
        <Input id="pp-amount" type="number" inputMode="decimal" min={0} step={money.step} addonLeft={money.symbol} value={amount} onChange={(e) => setAmount(e.target.value)} className="tabular" />
      </Field>
      <Field label={t("common.paymentMethod")} htmlFor="pp-method" required>
        <Select id="pp-method" value={method} onChange={(e) => setMethod(e.target.value)} options={PURCHASE_PAYMENT_METHODS.map((m) => ({ value: m.value, label: t(m.labelKey) }))} />
      </Field>
      <Field label={`${t("common.reference")} (${t("common.optional")})`} htmlFor="pp-reference">
        <Input id="pp-reference" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** Cancel an order that is not received. Money already paid must come back from the supplier first. */
export function CancelPurchaseDialog({ purchase, onClose, onSaved }) {
  const { t } = useI18n();
  const { money } = useFormat();
  const toast = useToast();
  const [returned, setReturned] = useState(false);
  const [reason, setReason] = useState("");
  const { saving, error, setError, run } = useSubmit(onClose, onSaved);
  const paid = purchase.amount_paid > 0;

  return (
    <FormDialog
      formId="cancel-purchase-form"
      title={t("purchases.cancelTitle")}
      description={purchase.number}
      submitLabel={t("purchases.cancelTitle")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (paid && !returned) return setError(t("purchases.confirmReturned"));
        run(async () => {
          const saved = await api.cancelPurchase(purchase.id, { refund_received: returned, reason: reason.trim() || null });
          toast.success(t("purchases.cancelled"));
          return saved;
        });
        return undefined;
      }}
    >
      <p className="text-sm text-fg-secondary">{t("purchases.cancelHint")}</p>
      {paid && (
        <Alert variant="warning">
          <Checkbox label={t("purchases.moneyReturned", { amount: money.format(purchase.amount_paid, { rate: purchase.exchange_rate }) })} checked={returned} onChange={(e) => setReturned(e.target.checked)} />
        </Alert>
      )}
      <Field label={`${t("refunds.reason")} (${t("common.optional")})`} htmlFor="cp-reason">
        <Textarea id="cp-reason" rows={2} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
