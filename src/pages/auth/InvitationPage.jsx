import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { MIN_PASSWORD } from "../../config/security.js";
import { googleErrorKey } from "../../config/googleSignIn.js";
import { api, errorMessage, fieldErrors, tokenStore } from "../../services/api.js";
import { GoogleButton } from "../../components/auth/GoogleButton.jsx";
import { Alert, Button, Field, Input, Spinner } from "../../components/ui/index.js";
import { AuthShell } from "./PasswordPages.jsx";

/** An invited person joins with Google or with a new password. The email comes from the invitation. */
export default function InvitationPage() {
  const { t } = useI18n();
  const { user, isAuthenticated, initializing, startSession, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [invitation, setInvitation] = useState(null);
  const [problem, setProblem] = useState(token ? null : "invitation_invalid");
  const [form, setForm] = useState({ name: "", password: "", confirm: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    api.previewInvitation({ token }).then(
      (data) => active && setInvitation(data),
      (err) => {
        if (!active) return;
        if (err?.code) setProblem(err.code);
        else setFormError(errorMessage(err, t));
      },
    );
    return () => {
      active = false;
    };
  }, [token, t]);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.name.trim()) errs.name = t("validation.required");
    if (!form.password) errs.password = t("validation.required");
    else if (form.password.length < MIN_PASSWORD) errs.password = t("validation.minLength", { min: MIN_PASSWORD });
    if (form.password !== form.confirm) errs.confirm = t("validation.passwordMatch");
    setErrors(errs);
    setFormError(null);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const joined = await api.register({ name: form.name.trim(), email: invitation.email, password: form.password, password_confirmation: form.confirm, invitation_token: token });
      tokenStore.set(joined.token);
      await startSession(joined.user);
      navigate("/", { replace: true });
    } catch (err) {
      const fields = fieldErrors(err, t);
      setErrors({ name: fields.name, password: fields.password });
      if (!fields.name && !fields.password) setFormError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  };

  let content;
  if (problem) content = <Alert variant="danger">{t(googleErrorKey(problem))}</Alert>;
  else if (formError && !invitation) content = <Alert variant="danger">{formError}</Alert>;
  else if (!invitation || initializing) content = <div className="flex justify-center py-6" role="status"><Spinner /></div>;
  else if (isAuthenticated && !saving) {
    content = (
      <div className="space-y-4">
        <Alert variant="info">{t("invitations.signedIn", { name: user.name })}</Alert>
        <Button fullWidth size="lg" onClick={logout}>{t("auth.logout")}</Button>
      </div>
    );
  } else {
    content = (
      <>
        <GoogleButton label={t("auth.continueWithGoogle")} fields={{ invitation_token: token }} />
        <p className="mt-2 text-center text-xs text-fg-muted">{t("invitations.sameEmail", { email: invitation.email })}</p>
        <p className="my-5 text-center text-xs text-fg-muted">{t("invitations.orPassword")}</p>
        <form onSubmit={submit} noValidate className="space-y-4">
          {formError && <Alert variant="danger">{formError}</Alert>}
          <Field label={t("common.email")} htmlFor="join-email">
            <Input id="join-email" type="email" value={invitation.email} readOnly autoComplete="username" />
          </Field>
          <Field label={t("users.fullName")} htmlFor="join-name" required error={errors.name}>
            <Input id="join-name" autoComplete="name" value={form.name} onChange={set("name")} error={!!errors.name} />
          </Field>
          <Field label={t("common.password")} htmlFor="join-password" required error={errors.password}>
            <Input id="join-password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} error={!!errors.password} />
          </Field>
          <Field label={t("users.confirmPassword")} htmlFor="join-confirm" required error={errors.confirm}>
            <Input id="join-confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} error={!!errors.confirm} />
          </Field>
          <Button type="submit" size="lg" fullWidth loading={saving}>{t("invitations.join")}</Button>
        </form>
      </>
    );
  }

  return (
    <AuthShell
      title={t("invitations.welcome")}
      subtitle={invitation ? t("invitations.welcomeHint", { business: invitation.business_name, role: invitation.role_name }) : ""}
    >
      {content}
    </AuthShell>
  );
}
