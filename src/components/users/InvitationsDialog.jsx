import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useI18n } from "../../i18n/index.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useAsync } from "../../hooks/index.js";
import { api, errorMessage, fieldErrors } from "../../services/api.js";
import { useLookups } from "../data-display/ResourcePage.jsx";
import { StatusBadge } from "../data-display/StatusBadge.jsx";
import { Alert, Button, ErrorState, Field, Input, Modal, Select, Skeleton, useToast } from "../ui/index.js";

// The server refuses these roles too. An administrator is added with "Add user".
const isPrivileged = (role) => ["super_admin", "admin"].includes(String(role.slug).replace("-", "_"));

const linkFor = (token) => `${window.location.origin}${window.location.pathname}#/invitation?token=${encodeURIComponent(token)}`;

/** Invite a person with a personal link, and see or stop the open invitations. */
export function InvitationsDialog({ onClose }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const { can } = useAuth();
  const toast = useToast();
  const { data: lookups } = useLookups(["roles", "branches"]);
  const { data: invitations, loading, error, reload } = useAsync(() => api.invitations(), []);
  const [form, setForm] = useState({ email: "", role_id: "", branch_id: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null); // { email, link, sent, failed }
  const [copied, setCopied] = useState(false);
  const [stopping, setStopping] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const options = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));

  const submit = async (e) => {
    e.preventDefault();
    const missing = {};
    if (!form.email.trim()) missing.email = t("validation.required");
    else if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) missing.email = t("validation.email");
    if (!form.role_id) missing.role_id = t("validation.required");
    if (!form.branch_id) missing.branch_id = t("validation.required");
    setErrors(missing);
    setFormError(null);
    if (Object.keys(missing).length) return;
    setSaving(true);
    try {
      const { invitation, token, email_status: emailStatus } = await api.createInvitation({ email: form.email.trim(), role_id: Number(form.role_id), branch_id: Number(form.branch_id) });
      setCreated({ email: invitation.email, link: linkFor(token), sent: emailStatus === "sent", failed: emailStatus === "failed" });
      setCopied(false);
      setForm({ email: "", role_id: "", branch_id: "" });
      reload();
    } catch (err) {
      const fields = fieldErrors(err, t);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
    } catch {
      // Not allowed by the browser: the link is selected, so it can be copied by hand
      document.getElementById("invite-link")?.select();
    }
  };

  const stop = async (id) => {
    setStopping(id);
    try {
      await api.revokeInvitation(id);
      toast.success(t("invitations.stopped"));
      reload();
    } catch (err) {
      toast.error(errorMessage(err, t));
    } finally {
      setStopping(null);
    }
  };

  return (
    <Modal open onClose={onClose} size="lg" title={t("invitations.title")} description={t("invitations.hint")}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {formError && <Alert variant="danger">{formError}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label={t("common.email")} htmlFor="invite-email" required error={errors.email}>
            <Input id="invite-email" type="email" value={form.email} onChange={set("email")} error={!!errors.email} />
          </Field>
          <Field label={t("common.role")} htmlFor="invite-role" required error={errors.role_id}>
            <Select id="invite-role" value={form.role_id} onChange={set("role_id")} error={!!errors.role_id} placeholder={t("invitations.selectRole")} options={options((lookups?.roles || []).filter((r) => !isPrivileged(r)))} />
          </Field>
          <Field label={t("common.branch")} htmlFor="invite-branch" required error={errors.branch_id}>
            <Select id="invite-branch" value={form.branch_id} onChange={set("branch_id")} error={!!errors.branch_id} placeholder={t("pos.selectBranch")} options={options(lookups?.branches)} />
          </Field>
        </div>
        <Button type="submit" loading={saving}>{t("invitations.create")}</Button>
      </form>

      {created && (
        <Alert variant={created.sent ? "success" : "warning"} className="mt-5" title={t(created.sent ? "invitations.sent" : "invitations.ready", { email: created.email })}>
          <p>{t(created.sent ? "invitations.sentHint" : created.failed ? "invitations.emailFailed" : "invitations.emailOff")}</p>
          <div className="mt-3 flex gap-2">
            <Input id="invite-link" readOnly value={created.link} aria-label={t("invitations.link")} onFocus={(e) => e.target.select()} />
            <Button variant="outline" leftIcon={copied ? Check : Copy} onClick={copy}>{t(copied ? "common.copied" : "common.copy")}</Button>
          </div>
        </Alert>
      )}

      <div className="mt-6 border-t border-border pt-4">
        {loading && !invitations ? (
          <Skeleton className="h-16 w-full" />
        ) : error ? (
          <ErrorState compact error={error} onRetry={reload} />
        ) : !invitations?.length ? (
          <p className="text-sm text-fg-muted">{t("invitations.none")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-fg">{inv.email}</p>
                  <p className="text-xs text-fg-muted">{[inv.role?.name, inv.branch?.name, t("invitations.until", { date: fmt.date(inv.expires_at) })].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={inv.status} />
                  {inv.status === "pending" && can(["invitations.delete", "users.delete"]) && (
                    <Button size="sm" variant="outline" loading={stopping === inv.id} onClick={() => stop(inv.id)}>{t("invitations.stop")}</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
