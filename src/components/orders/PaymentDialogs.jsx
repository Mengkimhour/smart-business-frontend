import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { api } from "../../services/api.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { Alert, Field, FormDialog, Input, RadioGroup, Select, Textarea, useSubmit, useToast } from "../ui/index.js";

/** The customer paid a waiting order in another way (cash, card or bank transfer). */
export function MarkPaidDialog({ order, amount, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const { saving, error, run } = useSubmit(onClose, onSaved);

  return (
    <FormDialog
      formId="mark-paid-form"
      title={t("orders.markPaid")}
      description={`${order.number} · ${amount}`}
      submitLabel={t("orders.markPaid")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const saved = await api.markOrderPaid(order.id, { method, reference: reference.trim() || null });
          toast.success(t("orders.statusUpdated"));
          return saved;
        });
      }}
    >
      <p className="text-sm text-fg-secondary">{t("orders.markPaidHint")}</p>
      <Field label={t("common.paymentMethod")} htmlFor="mp-method" required>
        <Select
          id="mp-method"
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
        <Field label={`${t("common.reference")} (${t("common.optional")})`} htmlFor="mp-reference">
          <Input id="mp-reference" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  );
}

/** A manager decides about a QR payment that the bank answer could not decide. */
export function PaymentReviewDialog({ order, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const { can } = useAuth();
  const [decision, setDecision] = useState(can("payments.approve") ? "approve" : "reject");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const { saving, error, setError, run } = useSubmit(onClose, onSaved);

  return (
    <FormDialog
      formId="review-form"
      title={t("payments.reviewTitle")}
      description={order.number}
      submitLabel={t("common.save")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (decision === "approve" && !reference.trim()) return setError(t("payments.referenceRequired"));
        if (!note.trim()) return setError(t("payments.noteRequired"));
        run(async () => {
          const result = await api.reviewPayment(order.payment_id, { decision, reference: reference.trim() || null, note: note.trim() });
          toast.success(t("orders.statusUpdated"));
          return result;
        });
        return undefined;
      }}
    >
      <Alert variant="warning">{t("payments.reviewHint")}</Alert>
      <RadioGroup
        name="decision"
        value={decision}
        onChange={setDecision}
        options={[
          can("payments.approve") && { value: "approve", label: t("payments.approve") },
          can("payments.reject") && { value: "reject", label: t("payments.reject") },
        ].filter(Boolean)}
      />
      {decision === "approve" && (
        <Field label={t("payments.bankReference")} htmlFor="rv-reference" required>
          <Input id="rv-reference" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      )}
      <Field label={t("common.note")} htmlFor="rv-note" required>
        <Textarea id="rv-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** The bank reference proves that the money of a card, bank or QR refund was sent. */
export function ConfirmRefundDialog({ refund, amount, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const [reference, setReference] = useState(refund.external_reference || "");
  const { saving, error, setError, run } = useSubmit(onClose, onSaved);

  return (
    <FormDialog
      formId="confirm-refund-form"
      title={t("refunds.confirmTitle")}
      description={`${refund.number} · ${amount}`}
      submitLabel={t("common.confirm")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (!reference.trim()) return setError(t("payments.referenceRequired"));
        run(async () => {
          const saved = await api.confirmRefund(refund.id, { external_reference: reference.trim() });
          toast.success(t("refunds.confirmed"));
          return saved;
        });
        return undefined;
      }}
    >
      <Field label={t("payments.bankReference")} htmlFor="cr-reference" required hint={t("refunds.confirmHint")}>
        <Input id="cr-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
