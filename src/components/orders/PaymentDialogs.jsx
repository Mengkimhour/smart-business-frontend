import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { api } from "../../services/api.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { MIN_REASON } from "../../config/limits.js";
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

/** Old QR payments cannot be sent back with the same method. */
const refundMethod = (order) => (["cash", "card", "bank_transfer"].includes(order.payment_method) ? order.payment_method : "bank_transfer");

/** Was money received for this order? Then a cancellation is also a refund. */
export const hasMoney = (order) => ["paid", "partial", "partially_refunded"].includes(order.payment_status);

/** How the money of a cancelled order goes back to the customer. */
function RefundFields({ method, setMethod, reference, setReference, amount }) {
  const { t } = useI18n();
  return (
    <>
      <Field label={t("refunds.method")} htmlFor="co-method" required hint={t(method === "cash" ? "refunds.cashHint" : "orders.bankRefundHint")}>
        <Select
          id="co-method"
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
        <Field label={`${t("payments.bankReference")} (${t("common.optional")})`} htmlFor="co-reference">
          <Input id="co-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      )}
      <p className="text-sm text-fg-secondary">{t("orders.moneyBack", { amount })}</p>
    </>
  );
}

/** Cancel an order now, or ask a manager to do it (`request`). The reason stays in the history. */
export function CancelOrderDialog({ order, amount, request = false, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState(refundMethod(order));
  const [reference, setReference] = useState("");
  const { saving, error, setError, run } = useSubmit(onClose, onSaved);
  const refund = !request && hasMoney(order);
  const title = t(request ? "orders.requestCancel" : "orders.cancelOrder");

  return (
    <FormDialog
      formId="cancel-order-form"
      title={title}
      description={`${order.number} · ${amount}`}
      submitLabel={title}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim().length < MIN_REASON) return setError(t("orders.reasonRequired"));
        run(async () => {
          const text = { reason: reason.trim() };
          const saved = request
            ? await api.requestCancellation(order.id, text)
            : await api.cancelOrder(order.id, refund ? { ...text, refund_method: method, external_reference: (method !== "cash" && reference.trim()) || null } : text);
          toast.success(t(request ? "orders.cancelRequested" : saved?.refund_unconfirmed ? "orders.cancelledToConfirm" : "orders.cancelled", { number: order.number }));
          return saved;
        });
        return undefined;
      }}
    >
      <Alert variant={refund ? "warning" : "info"}>{t(request ? "orders.requestCancelHint" : refund ? "orders.cancelPaidHint" : "orders.cancelConfirm")}</Alert>
      <Field label={t("refunds.reason")} htmlFor="co-reason" required>
        <Textarea id="co-reason" rows={2} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("orders.reasonPlaceholder")} data-autofocus />
      </Field>
      {refund && <RefundFields {...{ method, setMethod, reference, setReference, amount }} />}
    </FormDialog>
  );
}

/** A manager says yes or no to the request of a cashier. */
export function DecideCancellationDialog({ order, amount, approve, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [method, setMethod] = useState(refundMethod(order));
  const [reference, setReference] = useState("");
  const { saving, error, setError, run } = useSubmit(onClose, onSaved);
  const request = order.cancellation_request;
  const refund = approve && hasMoney(order);
  const title = t(approve ? "orders.approveCancel" : "orders.rejectCancel");

  return (
    <FormDialog
      formId="decide-cancel-form"
      title={title}
      description={`${order.number} · ${amount}`}
      submitLabel={title}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (!approve && !note.trim()) return setError(t("payments.noteRequired"));
        run(async () => {
          const payload = { note: note.trim() || null };
          if (refund) Object.assign(payload, { refund_method: method, external_reference: (method !== "cash" && reference.trim()) || null });
          const saved = await api.decideCancellation(request.id, approve ? "approve" : "reject", payload);
          toast.success(t(approve ? "orders.cancelled" : "orders.cancelRejected", { number: order.number }));
          return saved;
        });
        return undefined;
      }}
    >
      <Alert variant="info">
        <p className="font-medium">{t("orders.requestedBy", { name: request.requested_by || "—" })}</p>
        <p className="mt-1 break-words">{request.reason}</p>
      </Alert>
      {refund && <RefundFields {...{ method, setMethod, reference, setReference, amount }} />}
      <Field label={approve ? `${t("common.note")} (${t("common.optional")})` : t("common.note")} htmlFor="dc-note" required={!approve}>
        <Textarea id="dc-note" rows={2} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** A manager decides about an old QR payment that never got a final result. */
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

/** The bank reference proves that the money of a card or bank refund was sent. */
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
