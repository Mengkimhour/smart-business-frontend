import { useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { useI18n } from "../../i18n/index.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useAsync, usePolling } from "../../hooks/index.js";
import { api, errorMessage, fieldErrors } from "../../services/api.js";
import { useLookups } from "../data-display/ResourcePage.jsx";
import { StatusBadge } from "../data-display/StatusBadge.jsx";
import { Alert, Button, ErrorState, Field, Input, Modal, Select, Skeleton, useToast } from "../ui/index.js";

// The server refuses these roles too. An administrator is added with "Add user".
const isPrivileged = (role) => ["super_admin", "admin"].includes(String(role.slug).replace("-", "_"));

const linkFor = (token) => `${window.location.origin}${window.location.pathname}#/invitation?token=${encodeURIComponent(token)}`;

// Color and text for the new invitation, by email status
const NOTES = {
  queued: ["info", "onItsWay"],
  sending: ["info", "onItsWay"],
  sent: ["success", "sentHint"],
  failed: ["warning", "emailFailed"],
};

const isSending = (inv) => inv.status === "pending" && ["queued", "sending"].includes(inv.email_status);

/** Puts the new email status into the list. */
const merge = (rows) => (list) => (list || []).map((inv) => ({ ...inv, ...rows.find((r) => r.id === inv.id) }));

/** Invite a person with a personal link, and see or stop the open invitations. */
export function InvitationsDialog({ onClose }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const { can } = useAuth();
  const toast = useToast();
  const { data: lookups } = useLookups(["roles", "branches"]);
  const { data: invitations, loading, error, reload, setData } = useAsync(() => api.invitations(), []);
  const [form, setForm] = useState({ email: "", role_id: "", branch_id: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null); // { id, email, link, status }
  const [copied, setCopied] = useState(false);
  const [stopping, setStopping] = useState(null);
  const [sending, setSending] = useState(null);

  // The queue worker sends the emails. Ask for the result only while one is on its way.
  const waiting = (invitations || []).filter(isSending).map((inv) => inv.id).slice(0, 100);
  usePolling(async () => setData(merge(await api.invitationEmailStatus(waiting))), waiting.join(","));
  const createdStatus = invitations?.find((inv) => inv.id === created?.id)?.email_status || created?.status;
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
      setCreated({ id: invitation.id, email: invitation.email, link: linkFor(token), status: emailStatus });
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

  const sendAgain = async (id) => {
    setSending(id);
    try {
      const row = await api.resendInvitation(id);
      setData(merge([row]));
    } catch (err) {
      toast.error(errorMessage(err, t));
      reload();
    } finally {
      setSending(null);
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
        <Alert variant={NOTES[createdStatus]?.[0] || "warning"} className="mt-5" title={t(createdStatus === "sent" ? "invitations.sent" : "invitations.ready", { email: created.email })}>
          <p>{t(`invitations.${NOTES[createdStatus]?.[1] || "emailOff"}`)}</p>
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
                  {inv.status === "pending" && inv.email_status === "failed" && <p className="mt-1 text-xs text-danger">{t(`invitations.errors.${inv.email_error || "other"}`)}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {inv.status === "pending" && inv.email_status && (
                    <span className="inline-flex items-center gap-1 text-fg-muted" role="status" title={t("invitations.emailStatus")}>
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="sr-only">{t("invitations.emailStatus")}:</span>
                      <StatusBadge status={inv.email_status} />
                    </span>
                  )}
                  <StatusBadge status={inv.status} />
                  {inv.status === "pending" && inv.can_send_email && can(["invitations.create", "users.create"]) && (
                    <Button size="sm" variant="outline" loading={sending === inv.id} onClick={() => sendAgain(inv.id)}>{t(inv.email_status === "failed" ? "invitations.retry" : "invitations.sendAgain")}</Button>
                  )}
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
