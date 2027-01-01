import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { googleErrorKey, openGoogle } from "../../config/googleSignIn.js";
import { api, errorMessage } from "../../services/api.js";
import { FormDialog, useSubmit } from "../ui/FormDialog.jsx";
import { Alert, Badge, Button, Card, CardContent, CardHeader, Field, Input, useToast } from "../ui/index.js";

// A code works once. React may run the effect twice in development.
const usedCodes = new Set();

/** Connects the own user with a Google account. The email of the Google account can be different. */
export function GoogleAccountCard() {
  const { t } = useI18n();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [asking, setAsking] = useState(null); // "connect" | "disconnect"
  const [error, setError] = useState(() => (params.get("google_error") ? t(googleErrorKey(params.get("google_error"))) : null));
  const code = params.get("google_code");
  const connected = !!user?.google_connected;

  useEffect(() => {
    if (!code || usedCodes.has(code)) return;
    usedCodes.add(code);
    setParams({}, { replace: true });
    api.googleLink({ code }).then(
      () => {
        setUser((u) => ({ ...u, google_connected: true }));
        toast.success(t("google.connectedNow"));
      },
      (err) => setError(errorMessage(err, t)),
    );
  }, [code, setParams, setUser, toast, t]);

  return (
    <Card>
      <CardHeader title={t("google.title")} description={t("google.hint")} />
      <CardContent className="space-y-4">
        {error && <Alert variant="danger" onClose={() => setError(null)}>{error}</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Badge variant={connected ? "success" : "neutral"}>{t(connected ? "google.connected" : "google.notConnected")}</Badge>
          <Button variant="outline" onClick={() => setAsking(connected ? "disconnect" : "connect")}>
            {t(connected ? "google.disconnect" : "google.connect")}
          </Button>
        </div>
      </CardContent>
      {asking && <PasswordDialog action={asking} onClose={() => setAsking(null)} onDisconnected={() => setUser((u) => ({ ...u, google_connected: false }))} />}
    </Card>
  );
}

function PasswordDialog({ action, onClose, onDisconnected }) {
  const { t } = useI18n();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const connecting = action === "connect";
  const { saving, error, setError, run } = useSubmit(onClose);

  const submit = (e) => {
    e.preventDefault();
    if (!password) return setError(t("validation.required"));
    return run(async () => {
      if (connecting) {
        const { ticket } = await api.googleLinkStart({ current_password: password });
        openGoogle({ link_ticket: ticket });
      } else {
        await api.googleUnlink({ current_password: password });
        onDisconnected();
        toast.success(t("google.disconnectedNow"));
      }
    });
  };

  return (
    <FormDialog
      title={t(connecting ? "google.connect" : "google.disconnect")}
      description={t(connecting ? "google.connectHint" : "google.disconnectHint")}
      formId="google-password"
      submitLabel={t(connecting ? "auth.continueWithGoogle" : "google.disconnect")}
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field label={t("settings.currentPassword")} htmlFor="google-current" required>
        <Input id="google-current" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
