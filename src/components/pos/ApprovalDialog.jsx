import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { api } from "../../services/api.js";
import { MIN_REASON } from "../../config/limits.js";
import { Field, FormDialog, Input, useSubmit } from "../ui/index.js";

/**
 * A manager signs in for one sale, because the discount is higher than the cashier may give or
 * because of wholesale prices. The cashier stays signed in. The server checks the same limits.
 */
export function ApprovalDialog({ branchId, discount, wholesale, onClose, onApproved }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ email: "", password: "", reason: "" });
  const { saving, error, setError, run } = useSubmit(onClose, onApproved);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const what = [discount > 0 && `${t("common.discount")} ${discount}%`, wholesale && t("pos.modes.wholesale")].filter(Boolean).join(" · ");

  return (
    <FormDialog
      formId="approval-form"
      title={t("pos.approval")}
      description={what}
      submitLabel={t("common.confirm")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.email.trim() || !form.password) return setError(t("pos.approvalSignIn"));
        if (form.reason.trim().length < MIN_REASON) return setError(t("orders.reasonRequired"));
        run(() => api.approveSale({ email: form.email.trim(), password: form.password, reason: form.reason.trim(), branch_id: branchId, discount_percent: discount, wholesale }));
        return undefined;
      }}
    >
      <p className="text-sm text-fg-secondary">{t("pos.approvalHint")}</p>
      <Field label={t("pos.managerEmail")} htmlFor="ap-email" required>
        <Input id="ap-email" type="email" autoComplete="off" value={form.email} onChange={set("email")} data-autofocus />
      </Field>
      <Field label={t("common.password")} htmlFor="ap-password" required>
        {/* "new-password" keeps the browser from saving the password of the manager on this till */}
        <Input id="ap-password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
      </Field>
      <Field label={t("refunds.reason")} htmlFor="ap-reason" required>
        <Input id="ap-reason" maxLength={255} value={form.reason} onChange={set("reason")} placeholder={t("pos.approvalReason")} />
      </Field>
    </FormDialog>
  );
}
